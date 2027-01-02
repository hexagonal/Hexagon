import EffectInference.Receivers
namespace Dep.Values
open Dep.Param Dep.Recur
variable {n b k m : Nat}

-- A resolved invocation template. n captured origins, m fresh origins,
-- b definition permissions, k equations for member invocation stages.
-- Obtaining the function value is separate from calling it.
inductive Plan (n b k m : Nat) where
  | held (e : E n b k)
  | fresh (i : Fin m)
  | choice (l r : Plan n b k m)
  | use (j : Fin k) (a : Fin n → Plan n b k m)

def plug (y : Fin m → E n b k) : Plan n b k m → E n b k
  | .held e => e
  | .fresh i => y i
  | .choice l r => .join (plug y l) (plug y r)
  | .use j a => .call j fun i => plug y (a i)

def readAt (s : Sol n k) (p : Env b) (x : Env n) (y : Env m) :
    Plan n b k m → Bool
  | .held e => eval s (freeze p e) x
  | .fresh i => y i
  | .choice l r => readAt s p x y l || readAt s p x y r
  | .use j a => s j (fun i => readAt s p x y (a i))

-- No recursive solution needs to be known when filling a template.
-- This equivalence holds at each approximation, including the initial one.
theorem plugged (s : Sol n k) (p : Env b) (x : Env n) (y : Fin m → E n b k)
    (t : Plan n b k m) :
    eval s (freeze p (plug y t)) x =
      readAt s p x (fun i => eval s (freeze p (y i)) x) t := by
  induction t with
  | held _ | fresh _ => rfl
  | choice l r ih ij => simp only [plug,freeze,eval,readAt,ih,ij]
  | use j a ih => simp only [plug,freeze,eval,readAt,ih]

def direct (j : Fin k) : Plan n b k n := .use j .fresh
theorem sameEdge (j : Fin k) (y : Fin n → E n b k) :
    plug y (direct j) = .call j y := rfl

-- A receiver given a member is checked on its fixed promised domain.
-- The maximum bounds every permitted invocation and is itself permitted.
theorem maximum (s : Sol n k) (hs : AllAdd s) (p : Env b) (x : Env n)
    (t : Plan n b k m) (c : Env m) (v : Bool) :
    (readAt s p x c t → v) ↔ ∀ y, Slots.le y c → readAt s p x y t → v := by
  have mono (y : Env m) (le : Slots.le y c) : readAt s p x y t → readAt s p x c t := by
    induction t with
    | held _ => exact id
    | fresh i => exact le i
    | choice l r ih ij =>
      simp only [readAt,Bool.or_eq_true]
      exact fun h => h.imp ih ij
    | use j a ih => exact monotone _ (hs j) _ _ ih
  exact ⟨fun h y le a => h (mono y le a),fun h => h c (fun _ => id)⟩

-- After choosing permissions, the function value retains an additive
-- effect on captured and future inputs together.
theorem joint (s : Sol n k) (hs : AllAdd s) (p : Env b) (t : Plan n b k m)
    (x u : Env n) (y v : Env m) :
    readAt s p (union x u) (union y v) t =
      (readAt s p x y t || readAt s p u v t) := by
  induction t with
  | held e => exact Recur.additive _ hs (freeze p e) x u
  | fresh _ => rfl
  | choice l r ih ij =>
    simp only [readAt,ih,ij]
    cases readAt s p x y l <;> cases readAt s p u v l <;> cases readAt s p x y r <;> rfl
  | use j a ih =>
    simp only [readAt,ih]
    exact hs j _ _

-- Product coordinates for later use are distinct even when ordinary
-- types happen to coincide. A written or stored interface can be tested
-- on zero and the individual permitted coordinates.
def jointRule (s : Sol n k) (p : Env b) (t : Plan n b k m) : Rule (n+m) :=
  fun z => readAt s p (fun i => z (Fin.castAdd m i)) (fun i => z (Fin.natAdd n i)) t

theorem additiveJoint (s : Sol n k) (hs : AllAdd s) (p : Env b) (t : Plan n b k m) :
    Additive (jointRule s p t) := fun _ _ => joint s hs p t _ _ _ _

theorem compareAll (s : Sol n k) (hs : AllAdd s) (p : Env b) (l r : Plan n b k m)
    (cx : Env n) (cy : Env m) :
    (Boundary.violations (encode (jointRule s p l)) (encode (jointRule s p r))).run
        (pair cx cy) = false ↔
    ∀ x y, Slots.le x cx → Slots.le y cy → readAt s p x y l → readAt s p x y r := by
  rw [Boundary.universal,reconstruct _ (additiveJoint s hs p l),
    reconstruct _ (additiveJoint s hs p r)]
  constructor
  · intro h x y a b
    have le : Slots.le (pair x y) (pair cx cy) := by
      intro i
      cases i using Fin.addCases with
      | left i => simp only [left]; exact a i
      | right i => simp only [right]; exact b i
    simpa only [jointRule,left,right] using h _ le
  · intro h z le
    apply h
    · intro i; simpa only [left] using le (Fin.castAdd m i)
    · intro i; simpa only [right] using le (Fin.natAdd n i)
end Dep.Values

namespace Dep.Values
open Dep.Param Dep.Recur
variable {n b k m : Nat}

-- Comparisons do not have to wait for permissions. For any additive
-- vector of captured and fresh inputs, one row gives the answer for
-- every setting of the definition permissions.
def probeAt (g : G n b k) (t : Plan n b k m) (cs : Fin (n+m) → Code b) (p : Env b) :=
  jointRule (solve (frozen g p)) p t (fun i => (cs i).run p)

theorem probeAdd (g : G n b k) (t : Plan n b k m) (cs : Fin (n+m) → Code b) :
    Additive (probeAt g t cs) := by
  induction t with
  | held e =>
    have h : probeAt g (.held e) cs =
        (row g e (fun i => cs (Fin.castAdd m i))).run := by
      funext p; rw [rowSpec]; rfl
    rw [h]; exact codeAdd _
  | fresh i => exact codeAdd (cs (Fin.natAdd n i))
  | choice l r ih ij =>
    intro p q
    change (probeAt g l cs (union p q) || probeAt g r cs (union p q)) =
      ((probeAt g l cs p || probeAt g r cs p) || (probeAt g l cs q || probeAt g r cs q))
    rw [ih,ij]
    cases probeAt g l cs p <;> cases probeAt g l cs q <;> cases probeAt g r cs p <;> rfl
  | use j a ih =>
    let args (p : Env b) := pair (fun i => probeAt g (a i) cs p) p
    have h : probeAt g (.use j a) cs =
        fun p => solve (lifted g) j (args p) := by
      funext p; unfold args; rw [specialize]; rfl
    rw [h]
    apply Dep.subst _ (iterAdd _ _ j)
    intro i
    cases i using Fin.addCases with
    | left i => simp only [left]; exact ih i
    | right i => simp only [right]; intro _ _; rfl

def bounds (g : G n b k) (l r : Plan n b k m) (cs : Fin (n+m) → Code b) : Rules b :=
  (none :: (List.finRange (n+m)).map some).map fun i =>
    ⟨encode (probeAt g l (probe cs i)),encode (probeAt g r (probe cs i))⟩

theorem compareBefore (g : G n b k) (l r : Plan n b k m) (cs : Fin (n+m) → Code b)
    (p : Env b) :
    Param.valid (bounds g l r cs) p ↔
    ∀ z, Slots.le z (fun i => (cs i).run p) →
      jointRule (solve (frozen g p)) p l z → jointRule (solve (frozen g p)) p r z := by
  let s := solve (frozen g p)
  let f := jointRule s p l
  let h := jointRule s p r
  have af : Additive f := additiveJoint _ (iterAdd _ _) _ _
  have ah : Additive h := additiveJoint _ (iterAdd _ _) _ _
  let z (o : Option (Fin (n+m))) := fun i => (probe cs o i).run p
  have off : z none = zero := by
    funext i; simp [z,probe,Code.run,zero]
  constructor
  · intro ok x le act
    have use (o : Option (Fin (n+m))) (mem : o ∈ none :: (List.finRange (n+m)).map some) :
        f (z o) → h (z o) := by
      have v := ok _ (List.mem_map_of_mem (f := fun i =>
        Bound.mk (encode (probeAt g l (probe cs i))) (encode (probeAt g r (probe cs i)))) mem)
      rw [reconstruct _ (probeAdd _ _ _),reconstruct _ (probeAdd _ _ _)] at v
      exact v
    have a : (encode f).run x := by rw [reconstruct _ af]; exact act
    rcases (run_iff _ _).mp a with base|⟨i,t,on⟩
    · have u := use none (by simp)
      rw [off] at u
      exact monotone _ ah zero x (by simp [zero]) (u base)
    · have u := use (some i) (by simp)
      have eq : z (some i) = single i := by
        funext j
        by_cases e : i = j
        · subst j; simp [z,probe,single,le i on]
        · apply Bool.eq_iff_iff.mpr; simp [z,probe,e,run_iff,zero,single]
      rw [eq] at u
      have src : f (single i) := (Bool.and_eq_true _ _).mp t |>.2
      exact monotone _ ah _ _ (by intro j w; simp [single] at w; subst j; exact on) (u src)
  · intro ok t mem
    obtain ⟨o,_,rfl⟩ := List.mem_map.mp mem
    simp only [reconstruct _ (probeAdd _ _ _)]
    apply ok
    intro i
    by_cases e : o = some i
    · simp [probe,e]
    · simp [probe,e,Code.run,zero]

theorem decideComparison (g : G n b k) (l r : Plan n b k m) (cs : Fin (n+m) → Code b) :
    Param.accepts (bounds g l r cs) ↔ ∃ p, ∀ z,
      Slots.le z (fun i => (cs i).run p) →
      jointRule (solve (frozen g p)) p l z → jointRule (solve (frozen g p)) p r z := by
  simp only [Param.decides,compareBefore]
end Dep.Values
