import Implied.Observations
namespace ConstraintStudy
namespace Spines
open Recipe Ty Fixed Examples Links Observations

-- One entry per independently available, oriented answer. Before it is
-- used the number of enclosing projections has no bound. Afterwards
-- using that same entry requires strictly fewer enclosing projections.
structure Fact where
  key : Ty
  ans : Ty
  limit : Option Nat := none
  deriving Repr

abbrev Book := List Fact

def newCount : Book → Nat
  | [] => 0
  | f::fs => (if f.limit.isNone then 1 else 0) + newCount fs

def remaining : Book → Nat
  | [] => 0
  | f::fs => f.limit.getD 0 + remaining fs

def earlier (b a : Book) :=
  newCount b < newCount a ∨ (newCount b = newCount a ∧ remaining b < remaining a)

def valid (d : Table) (s : Env) (b : Book) : Prop :=
  ∀ f ∈ b, run d s f.key = run d s f.ans

structure Move (d : Table) (b : Book) (t : Ty) where
  next : Book
  result : Ty
  smaller : earlier next b
  keeps : ∀ s, valid d s b → valid d s next ∧ run d s result = run d s t

-- Depth measures how many applications remain outside this occurrence.
def atKey (d : Table) (t : Ty) (depth : Nat) : (b : Book) → Option (Move d b t)
  | [] => none
  | f::fs =>
    if h : f.key = t ∧ (f.limit = none ∨ depth < f.limit.getD 0) then
      some ⟨{f with limit := some depth}::fs, f.ans, by
        unfold earlier
        rcases h.2 with a|a
        · simp [newCount,a]
        · cases e : f.limit with
          | none => simp [e] at a
          | some k =>
            simp [e] at a
            simp [newCount,remaining,e,a],
        by
          intro s vld
          have top := vld f (by simp)
          refine ⟨?_,by rw [←h.1]; exact top.symm⟩
          intro g m
          rcases List.mem_cons.mp m with rfl|m
          · exact top
          · exact vld g (List.mem_cons_of_mem _ m)⟩
    else
      match atKey d t depth fs with
      | none => none
      | some r => some ⟨f::r.next,r.result,by
          simpa [earlier,newCount,remaining] using r.smaller,
          by
            intro s vld
            have k := r.keeps s (fun g m => vld g (List.mem_cons_of_mem _ m))
            refine ⟨?_, k.2⟩
            intro g m
            rcases List.mem_cons.mp m with rfl|m
            · exact vld g (by simp)
            · exact k.1 g m⟩

-- A head query looks along the outer chain only. A node is already
-- visible, regardless of whether its children are known.
def step (d : Table) (b : Book) (t : Ty) (depth : Nat) : Option (Move d b t) :=
  match t with
  | ask p a =>
    match atKey d (ask p a) depth b with
    | some r => some r
    | none =>
      match step d b a (depth+1) with
      | none => none
      | some r => some ⟨r.next, project d p r.result, r.smaller, by
          intro s h
          have k := r.keeps s h
          exact ⟨k.1, by rw [commute,k.2]; rfl⟩⟩
  | v i => atKey d (v i) depth b
  | _ => none

structure Answer (d : Table) (b : Book) (t : Ty) where
  result : Ty
  sound : ∀ s, valid d s b → run d s result = run d s t

def readHead (d : Table) (b : Book) (t : Ty) : Answer d b t :=
  match step d b t 0 with
  | none => ⟨t,fun _ _ => rfl⟩
  | some r =>
    let a := readHead d r.next r.result
    ⟨a.result, by
      intro s h
      have k := r.keeps s h
      exact (a.sound s k.1).trans k.2⟩
termination_by (newCount b,remaining b)
decreasing_by
  have h := r.smaller
  unfold earlier at h
  rcases h with a|⟨a,l⟩
  · exact Prod.Lex.left _ _ a
  · rw [a]; exact Prod.Lex.right _ l

theorem preserves (d : Table) (s : Env) (ps : Eqs) (b : Book) (t : Ty)
    (sol : holds d s ps) (cert : ∀ f ∈ b, Related ps f.key f.ans) :
    run d s (readHead d b t).result = run d s t :=
  (readHead d b t).sound s (fun f m => Observations.sound d s sol (cert f m))

def fact (a b : Ty) : Fact := ⟨a,b,none⟩
def read (b : Book) (t : Ty) := (readHead table b (run table v t)).result
def p := item y
def q := item (v 2)
def row := item p
def first := fact p (op q)
def second := fact q nat

#guard read [first,second] row == nat && read [second,first] row == nat

#guard read [fact p (op (item owner))] row == item owner
#guard read [fact p (op (pair nat q))] row == pair nat q
#guard read [fact p (label (v 2)),second] row == nat
#guard read [fact p (label y)] row == label y
#guard read [fact p q,fact q p] p == p
#guard read [fact p (item p)] p == item p
#guard read [fact p (op nat)] row == nat
#guard read [fact row (op int)] row == op int

theorem anotherLookup (s : Env) (a : project table 0 (s 1) = op (project table 0 (s 2)))
    (b : project table 0 (s 2) = nat) : run table s row = nat := by
  change project table 0 (project table 0 (s 1)) = nat
  rw [a,b]; rfl

theorem conflict (s : Env) (a : project table 0 (s 1) = op nat) (z : Ty) :
    run table s row ≠ op z := by
  change project table 0 (project table 0 (s 1)) ≠ op z
  rw [a]
  change nat ≠ op z
  intro h; contradiction

theorem consistent (d : Table) (s : Env) (b c : Book) (t : Ty)
    (hb : valid d s b) (hc : valid d s c) :
    run d s (readHead d b t).result = run d s (readHead d c t).result :=
  ((readHead d b t).sound s hb).trans ((readHead d c t).sound s hc).symm
end Spines
end ConstraintStudy
