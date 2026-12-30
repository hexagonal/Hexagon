import Callbacks.Requirements
namespace CallStudy
namespace Settle
open Spine Construction Closing FinalCalls Requirements Diamond

-- An independently established target d and actual input contributions ps
-- keep their priority. Add a scalar lower bound to the FIRST nonempty
-- group. Do not let it turn an empty input group into a supplied seed.
def adjust (b : Option T) (ps out : Parts) : Parts × Parts :=
  match b with
  | none => (ps,out)
  | some m => if ps = [] then ([],(false,m)::out) else ((false,m)::ps,out)

def run (b : Option T) (ps out rs : Parts) (d : Option T) :=
  let x := adjust b ps out
  resolve x.1 x.2 rs d

theorem previous (ps out rs d) : run none ps out rs d = resolve ps out rs d := rfl

theorem order (b ps qs out alt rs ss d)
    (i : List.Perm ps qs) (o : List.Perm out alt) (r : List.Perm rs ss) :
    run b ps out rs d = run b qs alt ss d := by
  have e : ps = [] ↔ qs = [] := by
    simp only [← List.length_eq_zero_iff,i.length_eq]
  cases b with
  | none => exact FinalCalls.orderIndependent _ _ _ _ _ _ _ i o r
  | some m =>
    by_cases z : ps = []
    · simp only [run,adjust,z,e.mp z,ite_true]
      exact FinalCalls.orderIndependent _ _ _ _ _ _ _ (.refl _) (.cons _ o) r
    · simp only [run,adjust,z,mt e.mpr z,ite_false]
      exact FinalCalls.orderIndependent _ _ _ _ _ _ _ (.cons _ i) o r

-- Characterisation independent of adjust. A concrete choice has a
-- witness from the leading group or its lower bound. With a target,
-- only that target can be the answer.
def led (m : T) (ps out : Parts) (d : Option T) (t : T) :=
  match d with
  | some u => u = t
  | none => m = t ∨ ∃ p ∈ (if ps = [] then out else ps), p.2 = t

theorem pick (ps out d t) : choose ps out [] d = some t ↔
    accepts (ps ++ out) t ∧
    match d with
    | some u => u = t
    | none => ∃ p ∈ (if ps = [] then out else ps), p.2 = t := by
  have k : Readers.safe [] t := by simp [Readers.safe]
  rw [Closing.comparison,Readers.success]
  cases d with
  | some v => simp [Construction.exact,Construction.chosen,k]
  | none =>
    rw [Boundary.supplied]
    by_cases z : ps = [] <;> simp only [z,k,ite_true,ite_false,List.nil_append,
      List.mem_append] <;> grind

theorem characterize (m ps out rs d t) :
    run (some m) ps out rs d = .fixed t ↔
      m ≤ t ∧ accepts (ps ++ out) t ∧ led m ps out d t ∧ meets rs t := by
  have splitAt (xs) : accepts ((false,m)::xs) t ↔ m ≤ t ∧ accepts xs t := by
    simp [accepts,fits,Friendly.view]; intros; rfl
  by_cases h : ps = []
  · subst ps
    simp only [run,adjust,ite_true,fixed,emptyEvidence,List.cons_ne_nil,
      false_and,and_false,ite_false,pick,List.nil_append,splitAt,led]
    cases d <;> simp [and_assoc]
  · simp only [run,adjust,h,ite_false,fixed,emptyEvidence,List.cons_ne_nil,
      false_and,pick,List.cons_append,splitAt,led]
    cases d <;> simp [and_assoc]

theorem neverPending (m ps out rs d q) :
    run (some m) ps out rs d ≠ .pending q := by
  by_cases z : ps = [] <;> simp [run,adjust,z,FinalCalls.pending,emptyEvidence]

theorem first (m ps out rs t) (h : run (some m) ps out rs none = .fixed t)
    (v : T) (b : m ≤ v) (a : accepts (ps ++ out) v) : t ≤ v := by
  have l := ((characterize ..).mp h).2.2.1
  simp only [led] at l
  rcases l with rfl|⟨p,hp,rfl⟩
  · exact b
  · have k : p ∈ ps ++ out := by split at hp <;> simp_all
    exact (a p k).1

-- A candidate determined without a body cannot be displaced by a body.
-- A later check may fail.
theorem immovable (m ps out rs d x y)
    (early : ps ≠ [] ∨ d ≠ none ∨ out = [])
    (a : run (some m) ps [] [] d = .fixed x)
    (b : run (some m) ps out rs d = .fixed y) : x = y := by
  rw [characterize] at a b
  cases d with
  | some t => exact (show t = x from a.2.2.1).symm.trans b.2.2.1
  | none =>
    have firstLe (v w : T) (l : led m ps [] none v) (hw : m ≤ w)
        (f : accepts ps w) : v ≤ w := by
      rcases l with rfl|⟨p,k,rfl⟩
      · exact hw
      · split at k
        · simp at k
        · exact (f p k).1
    have ly : led m ps [] none y := by
      have k := b.2.2.1
      simp only [led] at k ⊢
      rcases early with e|e|e
      · simpa [e] using k
      · contradiction
      · rwa [e] at k
    exact Fin.le_antisymm (firstLe _ _ a.2.2.1 b.1 (fun p hp => b.2.1 p (by simp [hp])))
      (firstLe _ _ ly a.1 (by simpa using a.2.1))

-- No local candidate wins merely by being a lower bound if an additional
-- independent requirement does not hold there. Do not search larger types.
-- If an actual request wins, check the bound and that requirement at it.
def okAt (b : Option T) (P : T → Bool) (t : T) : Bool :=
  P t && b.all (fun lo => decide (lo ≤ t))
def check (b : Option T) (P : T → Bool) : Decision → Decision
  | .fixed t => if okAt b P t then .fixed t else .reject
  | z => z
def withExtra (b : Option T) (P : T → Bool) (ps out rs : Parts) (d : Option T) :=
  if emptyEvidence ps out d then
    check b P (run (b.filter P) ps out rs d)
  else check b P (run b ps out rs d)

theorem noGuess (m) (P : T → Bool) (rs t) (p : P m = false) :
    withExtra (some m) P [] [] rs none = .fixed t ↔
    (∃ r ∈ rs, r.2 = t) ∧ meets rs t ∧ m ≤ t ∧ P t = true := by
  have h : withExtra (some m) P [] [] rs none = .fixed t ↔
      asked rs = .fixed t ∧ okAt (some m) P t = true := by
    simp only [withExtra,emptyEvidence,true_and,ite_true,Option.filter,p,
      Bool.false_eq_true,ite_false,previous,resolve]
    cases asked rs <;> simp [check]
    split <;> grind
  rw [h,narrow]
  simp [okAt,and_comm,and_left_comm,and_assoc]

theorem preserved (m) (P : T → Bool) (rs) (p : P m = true) :
    withExtra (some m) P [] [] rs none =
      (if meets rs m then Decision.fixed m else Decision.reject) := by
  have z : run (some m) [] [] rs none =
      (if meets rs m then Decision.fixed m else Decision.reject) := by
    have f (t) : run (some m) [] [] rs none = .fixed t ↔ m = t ∧ meets rs t := by
      rw [characterize]; simp [led,accepts]; grind
    have g := neverPending m [] [] rs none
    cases w : run (some m) [] [] rs none <;> split <;> grind
  simp [withExtra,emptyEvidence,Option.filter,p,z]
  split <;> simp [check,okAt,p]

end Settle
end CallStudy
