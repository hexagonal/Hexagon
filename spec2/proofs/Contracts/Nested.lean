import Contracts.Following
namespace Dep.Following
open Dep.Param
variable {n m b k : Nat}

-- One component of a change of parameter contract. The source accepts a
-- black box measured on a fixed domain. The target supplies a follower.
-- The source may feed it *anything* in the source domain. Other arguments
-- x (including later inputs) keep their independent positions.
def give (x : Env n) (r : Rule m) (dom : Env m) := pair x (fun _ : Fin 1 => r dom)
def rebase (src : Rule (n+1)) (dom : Env m) : Rule n :=
  fun x => src (give x anyOn dom)

theorem addRebase (src : Rule (n+1)) (h : Additive src) (dom : Env m) :
    Additive (rebase src dom) := by
  intro x y
  have e : give (union x y) anyOn dom = union (give x anyOn dom) (give y anyOn dom) := by
    funext i
    cases i using Fin.addCases with
    | left i => simp only [give,left,union]
    | right i => simp [give,right,union]
  unfold rebase; rw [e,h]

-- Exact test against all runner behaviours allowed at the target.
-- Domain inclusion has already been checked. The target's promised
-- runner accepts at least dom and follows the local callbacks.
theorem universal (src : Rule (n+1)) (hs : Additive src) (dom : Env m) (dst : Rule n) :
    Below (rebase src dom) dst ↔
    ∀ r : Rule m, Additive r → fitsAt r dom .follows →
      ∀ x : Env n, src (give x r dom) → dst x := by
  constructor
  · intro bound r _ fit x hx
    apply bound x
    apply monotone src hs _ _ _ hx
    intro i
    cases i using Fin.addCases with
    | left i => simp only [give,left]; exact id
    | right i =>
      simp only [give,right]
      exact fit dom (fun _ => id)
  · intro h
    exact h anyOn (codeAdd _) (fun _ _ => id)

-- Probe decisions remain exact after re-indexing a wider source.
theorem finiteCheck (src : Rule (n+1)) (hs : Additive src) (dom : Env m) (dst : Rule n)
    (hd : Additive dst) :
    fits (rebase src dom) dst ↔ ∀ r : Rule m, Additive r → fitsAt r dom .follows →
      ∀ x : Env n, src (give x r dom) → dst x := by
  rw [complete _ _ (addRebase src hs dom) hd, universal _ hs]

-- The source p(g,h) = g(save) follows the maximum behaviour of g.
-- The target p(g : F,h) >-> Unit follows only h.
-- Treating the g column as zero in that conversion loses a real action.
def lose : Rule 1 := fun x => second (give x anyOn (zero : Env 1))
theorem lostAction :
    Below lose anyOn ∧
    ¬ Below (rebase second (allOn : Env 1)) anyOn ∧
    actual true (allOn : Env 1) = true ∧ anyOn (zero : Env 1) = false := by
  refine ⟨?_,?_,rfl,rfl⟩
  · intro x h
    change false = true at h
    contradiction
  · intro h
    exact Bool.false_ne_true (h zero rfl)

-- A genuine quiet-only source domain gives a different answer.
theorem restricted : Below (rebase second (zero : Env 1)) anyOn := by
  intro x h; change false = true at h; contradiction

-- Check closed promises and ordinary obligations together. Each
-- admitted parameter body adds a silence constraint at its worst captures.
structure Check (n b k m : Nat) where
  body : Values.Plan n b k m
  caps : Fin n → Code b
  dom : Env m

def need (g : G n b k) (c : Check n b k m) : Bound b :=
  ⟨Fields.forbidden g c.body c.caps, ⟨false,zero⟩⟩
def legalAll (g : G n b k) (cs : List (Check n b k m)) (rs : Rules b) (p : Env b) :=
  valid rs p ∧ ∀ c ∈ cs,
    Fields.Fits (Recur.solve (frozen g p)) p c.body (fun i => (c.caps i).run p) c.dom

theorem together (g : G n b k) (cs : List (Check n b k m)) (rs : Rules b) (p : Env b) :
    valid (rs ++ cs.map (need g)) p ↔ legalAll g cs rs p := by
  have off : (Code.mk false (zero : Env b)).run p = false := by simp [Code.run,zero]
  constructor
  · intro h
    refine ⟨fun e mem => h e (List.mem_append_left _ mem), ?_⟩
    intro c mem
    apply (Fields.compileCheck g c.body c.caps p c.dom).mp
    have no := h (need g c) (List.mem_append_right _ (List.mem_map_of_mem mem))
    simp only [need,off,Bool.false_eq_true,imp_false] at no
    exact Bool.eq_false_iff.mpr no
  · rintro ⟨h,closed⟩ e mem
    rcases List.mem_append.mp mem with old|new
    · exact h e old
    obtain ⟨c,mc,rfl⟩ := List.mem_map.mp new
    have hush := (Fields.compileCheck g c.body c.caps p c.dom).mpr (closed c mc)
    simp [need,hush]

theorem widest (g : G n b k) (cs : List (Check n b k m)) (rs : Rules b) (p : Env b)
    (ok : legalAll g cs rs p) :
    let a := pick (rs ++ cs.map (need g))
    legalAll g cs rs a ∧ Slots.le p a := by
  have r := greatest _ _ ((together _ _ _ _).mpr ok)
  exact ⟨(together _ _ _ _).mp r.1,r.2⟩

end Dep.Following
