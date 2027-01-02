import Contracts.Interval
namespace Dep.Boundary
open Dep.Review
variable {n m k : Nat}

-- Relative to the slot, not the entire result. A captured key keeps its
-- whole identity until it is looked up in its own maker's environment.
def relocate (pre : List Nat) (i : Key) : Key :=
  match i.origin with
  | .capture => i
  | .localArg => {i with owner := pre ++ i.owner}

def relative (pre : List Nat) (i : Key) : Option Key :=
  match i.origin with
  | .capture => some i
  | .localArg =>
    if i.owner.take pre.length = pre then
      some {i with owner := i.owner.drop pre.length}
    else none

theorem round (pre : List Nat) (i : Key) :
    relative pre (relocate pre i) = some i := by
  rcases i with ⟨o,w,a,b⟩; cases o <;> simp [relative,relocate]

theorem noCollision (pre : List Nat) (i j : Key)
    (h : relocate pre i = relocate pre j) : i = j := by
  have e := congrArg (relative pre) h
  simpa [round] using e

-- Work with resolved, slot-relative inputs. Validation below checks that
-- choosing the relative root is consistent with every original key.
def place (pre : List Nat) (p : Frame n) : Frame n :=
  ⟨fun i => relocate pre (p.key i),p.slot⟩
def resolved (pre : List Nat) (src dst : Frame n) :=
  src.slot = dst.slot ∧ ∀ i, relative pre (src.key i) = some (dst.key i)
theorem placed (p : Frame n) (pre : List Nat) : resolved pre (place pre p) p :=
  ⟨rfl,fun _ => round _ _⟩
theorem uniqueRoot {pre : List Nat} {src a b : Frame n} (h : resolved pre src a)
    (k : resolved pre src b) : a = b := by
  have keys : a.key = b.key := funext fun i => Option.some.inj ((h.2 i).symm.trans (k.2 i))
  have slots := h.1.symm.trans k.1
  cases a; cases b; congr

-- Local shape survives even when a particular output ignores that input.
-- Normalize into a shared ambient basis by substituting the actual
-- additive summaries for captures. Local keys use one common dictionary.
def locals (p : Frame n) :=
  ((List.finRange n).filter fun i => (p.key i).origin == .localArg).map
    fun i => (p.key i,p.slot.admits i)
abbrev Dict (m : Nat) := Key → Code m
def supply (localMap captures : Dict m) (name : Key) :=
  match name.origin with
  | .capture => captures name
  | .localArg => localMap name
def inputs (l c : Dict m) (p : Frame n) (x : Env m) : Env n :=
  fun i => (supply l c (p.key i)).run x
def denote (l c : Dict m) (p : Frame n) : Rule m :=
  fun x => p.slot.effect.run (inputs l c p x)
def admits (l c : Dict m) (p : Frame n) : Rule m :=
  fun x => (List.finRange n).any fun i => !p.slot.admits i && inputs l c p x i

theorem allowed (l c : Dict m) (p : Frame n) (x : Env m) :
    admits l c p x = false ↔ Slots.le (inputs l c p x) p.slot.admits := by
  simp [admits,Slots.le]
  exact forall_congr' fun i => by grind

theorem actionAdd (l c : Dict m) (p : Frame n) : Additive (denote l c p) :=
  subst _ (codeAdd p.slot.effect) (fun i => (supply l c (p.key i)).run) (fun _ => codeAdd _)

theorem violationAdd (l c : Dict m) (p : Frame n) : Additive (admits l c p) := by
  intro x y
  have u : ∀ i, inputs l c p (union x y) i = (inputs l c p x i || inputs l c p y i) :=
    fun i => codeAdd (supply l c (p.key i)) x y
  apply Bool.eq_iff_iff.mpr
  simp [admits,u]; grind

-- cap is the common admissible ambient domain, including the actual
-- permitted local inputs. Never omit the check that each frame accepts it.
def agree (cap : Env m) (l c d : Dict m) (p : Frame n) (q : Frame k) :=
  decide (locals p = locals q) &&
  test .read (encode (admits l c p)) ⟨false,zero⟩ cap &&
  test .read (encode (admits l d q)) ⟨false,zero⟩ cap &&
  test .both (encode (denote l c p)) (encode (denote l d q)) cap

theorem exact (cap : Env m) (l c d : Dict m) (p : Frame n) (q : Frame k) :
    agree cap l c d p q ↔ locals p = locals q ∧
    ∀ x, Slots.le x cap →
      Slots.le (inputs l c p x) p.slot.admits ∧ Slots.le (inputs l d q x) q.slot.admits ∧
      denote l c p x = denote l d q x := by
  simp only [agree,Bool.and_eq_true,decide_eq_true_eq,test_iff,respects,
    reconstruct _ (violationAdd _ _ _),reconstruct _ (actionAdd _ _ _)]
  have f : ∀ x : Env m, (Code.mk false zero).run x = false := by simp [Code.run,zero]
  simp only [f,Bool.false_eq_true,imp_false]
  have neg : ∀ b : Bool, (¬ b = true) ↔ b = false := by intro b; cases b <;> decide
  simp only [neg,allowed]
  exact ⟨fun ⟨⟨⟨k,h⟩,i⟩,j⟩ => ⟨k,fun x a => ⟨h x a,i x a,j x a⟩⟩,
    fun ⟨k,h⟩ => ⟨⟨⟨k,fun x a => (h x a).1⟩,fun x a => (h x a).2.1⟩,fun x a => (h x a).2.2⟩⟩

def localKey : Key := ⟨.localArg,[],0,[]⟩
def otherStage : Key := ⟨.localArg,[],0,[0]⟩
def plain := keyed root localKey second
def usesMaker := keyed root localKey first
def quietCap : Dict 2 := fun _ => ⟨false,zero⟩
def hereCap : Dict 2 := fun _ => encode first
def formal : Dict 2 := fun _ => encode second
theorem repaired :
    resolved [1] mine plain ∧ resolved [1,0] Owner.mineToo plain ∧
    agree allOn formal quietCap hereCap plain plain ∧
    ¬ agree allOn formal quietCap hereCap usesMaker usesMaker ∧
    ¬ agree allOn formal hereCap hereCap usesMaker plain ∧
    ¬ agree allOn formal hereCap hereCap plain (keyed root otherStage second) := by
  exact ⟨⟨rfl,by intro i; revert i; decide⟩,⟨rfl,by intro i; revert i; decide⟩,by decide,by decide,by decide,by decide⟩

end Dep.Boundary
